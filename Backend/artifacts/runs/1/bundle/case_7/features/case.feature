Feature: Verify the website's home page loads correctly
  Scenario: Verify the website's home page loads correctly
    Given I navigate to the website
    When I click the "Home" link
    Then I should see the home page with the title 'Automation Practice Website' and the 'Automation Exercise' logo visible on the page