Feature: Verify the 'Home' link is accessible and functional
  Scenario: Verify the 'Home' link is accessible and functional
    Given I am on the page
    When I click the 'Home' link
    Then I should be redirected to the home page https://automationexercise.com and see the title 'Automation Exercise'.