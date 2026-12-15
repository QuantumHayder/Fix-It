"""Page object built from the inspection. Every locator was checked on the real page."""
from playwright.sync_api import Page


class TargetPage:
    URL = "https://automationexercise.com"

    def __init__(self, page: Page):
        self.page = page

    def open(self):
        self.page.goto(self.URL)

    @property
    def website_for_automation_practice_link(self):
        # link "Website for automation practice" (element #179)
        return self.page.get_by_role("link", name="Website for automation practice", exact=True)

    @property
    def home_link(self):
        # link "Home" (element #180)
        return self.page.get_by_text("Home", exact=True)

    @property
    def products_link(self):
        # link "\ue8f8 Products" (element #181)
        return self.page.get_by_role("link", name="\ue8f8 Products", exact=True)

    @property
    def cart_link(self):
        # link "Cart" (element #182)
        return self.page.get_by_text("Cart", exact=True)

    @property
    def signup_login_link(self):
        # link "Signup / Login" (element #183)
        return self.page.get_by_text("Signup / Login", exact=True)

    @property
    def api_testing_link(self):
        # link "API Testing" (element #185)
        return self.page.get_by_text("API Testing", exact=True)

    @property
    def video_tutorials_link(self):
        # link "Video Tutorials" (element #186)
        return self.page.get_by_text("Video Tutorials", exact=True)

    @property
    def contact_us_link(self):
        # link "Contact us" (element #187)
        return self.page.get_by_text("Contact us", exact=True)

    @property
    def automation_practice_website_link(self):
        # link "Automation Practice Website" (element #188)
        return self.page.get_by_role("link", name="Automation Practice Website", exact=True)

    @property
    def test_cases_link(self):
        # link "Test Cases" (element #189)
        return self.page.get_by_role("link", name="Test Cases", exact=True)

    @property
    def test_cases_button(self):
        # button "Test Cases" (element #190)
        return self.page.get_by_role("button", name="Test Cases", exact=True)

    @property
    def apis_list_for_practice_link(self):
        # link "APIs list for practice" (element #191)
        return self.page.get_by_role("link", name="APIs list for practice", exact=True)

    @property
    def apis_list_for_practice_button(self):
        # button "APIs list for practice" (element #192)
        return self.page.get_by_role("button", name="APIs list for practice", exact=True)

    @property
    def automation_engineers_link(self):
        # link "Automation Engineers" (element #198)
        return self.page.get_by_role("link", name="Automation Engineers", exact=True)

    @property
    def software_testing_tutorials_link(self):
        # link "Software Testing Tutorials" (element #199)
        return self.page.get_by_role("link", name="Software Testing Tutorials", exact=True)

    @property
    def api_testing_link_2(self):
        # link "API testing" (element #200)
        return self.page.get_by_role("link", name="API testing", exact=True)

    @property
    def t_shirt_link(self):
        # link "Men Tshirt" (element #215)
        return self.page.get_by_role("link", name="Men Tshirt", exact=True)

    @property
    def api_testing_tools_link(self):
        # link "API Testing Tools" (element #201)
        return self.page.get_by_role("link", name="API Testing Tools", exact=True)

    @property
    def sleeveless_dress_link(self):
        # link "Sleeveless Dress" (element #218)
        return self.page.get_by_role("link", name="Sleeveless Dress", exact=True)

    @property
    def automation_engineer_training_link(self):
        # link "Automation Engineer Training" (element #202)
        return self.page.get_by_role("link", name="Automation Engineer Training", exact=True)

    @property
    def stylish_dress_link(self):
        # link "Stylish Dress" (element #220)
        return self.page.get_by_role("link", name="Stylish Dress", exact=True)

    @property
    def element_5_h_m_link(self):
        # link "(5) H&M" (element #207)
        return self.page.get_by_role("link", name="(5) H&M", exact=True)

    @property
    def t_shirt_link(self):
        # link "Men Tshirt" (element #215)
        return self.page.get_by_role("link", name="Men Tshirt", exact=True)

    @property
    def dress_pattern_design_link(self):
        # link "Dress Pattern Design" (element #221)
        return self.page.get_by_role("link", name="Dress Pattern Design", exact=True)

    @property
    def t_shirt_link(self):
        # link "Men Tshirt" (element #215)
        return self.page.get_by_role("link", name="Men Tshirt", exact=True)

    @property
    def t_shirts_link(self):
        # link "T-Shirts" (element #216)
        return self.page.get_by_role("link", name="T-Shirts", exact=True)

    @property
    def your_email_address_textbox(self):
        # textbox "Your email address" (element #255)
        return self.page.get_by_role("textbox", name="Your email address", exact=True)

    @property
    def subscribe_button(self):
        # button "subscribe" (element #256)
        return self.page.locator("#subscribe")
